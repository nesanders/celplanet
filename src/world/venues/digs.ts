import * as THREE from 'three';
import type { Site } from '../../geo/ruins';
import { Pit } from '../pits';
import { ringArea } from '../../geo/geom';
import { CREAM, DARK, STEEL, TAU, WOOD, count, dig, find, Frame, type Ctx } from './kit';
import { heap } from './sites';

// An archaeological dig in progress: a square trench cut down in two steps, a grid of string over it,
// a plank across, what's been found in the bottom of it (a mosaic, a wall, a row of pots), the spoil
// heap (a ramp, to anyone on skates), an awning, a table of finds, a sieve, barrows and buckets, and
// people at it.

const EARTH = 0xb98a5a, EARTH2 = 0xa67648, SUBSOIL = 0xd2a873, POT = 0xd06a40, CANVAS = [0xf6f2e6, 0x8fc4e8, 0xf2c84a], TILES = [0xfaf2de, 0x2f4a78, 0xc2482f, 0xe0b04a];
const dice = (s: number) => () => (s = (s * 16807 + 11) % 2147483647) / 2147483647;

/** put one somewhere on the grounds of a site; false if there's no room */
export function digSite(c: Ctx, s: Site, seed: number): boolean {
  const rnd = dice((Math.abs(seed) % 1e6) + 7), v = { kind: 'site' as const, outer: s.outer, holes: s.holes, name: s.name } as Parameters<typeof find>[1];
  for (const [hu, hv] of [[9, 6.4], [7.4, 5.4], [5.6, 4.2]]) {
    const at = find(c, v, hu, hv, rnd, { tries: 70, slope: 1.5, road: 0.8, gap: 1.5 });
    if (at) { lay(Frame.at(c, at), hu, hv, rnd); return true; }
  }
  return false;
}

function lay(f: Frame, hu: number, hv: number, rnd: () => number) {
  const c = f.k, big = hu > 7, tu = big ? 3.6 : 2.7, tv = big ? 2.7 : 2.1, u0 = -hu + tu + 1.1, deep = 1.25, gy = (u: number, v: number) => { const p = f.p(u, 0, v); return c.world.terrain.at(p.x, p.z) - f.base; };
  const o = f.rect(u0 - tu, u0 + tu, -tv, tv), ring = ringArea(o) < 0 ? f.ring([u0 - tu, tv, u0 + tu, tv, u0 + tu, -tv, u0 - tu, -tv]) : o;
  // trodden earth all round
  f.fill(f.rect(-hu, hu, -hv, hv), '#cfa877'); f.line(ring, 0.5, '#a97c50', true);
  // the trench: half of it down to the floor, a step left at one end
  const local = (x: number, z: number): [number, number] => { const dx = x - f.x, dz = z - f.z; return [dx * f.c + dz * f.s, -dx * f.s + dz * f.c]; }, find1 = Math.floor(rnd() * 3), cut = u0 - tu * 0.3;
  const pit = new Pit((x, z) => c.world.terrain.at(x, z), ring, () => deep, 0, 0.16, 'trench');
  dig(c, pit, (band, _i, x, z) => {
    const [u, w] = local(x, z);
    if (band === 0) return EARTH2; if (band > 0) return EARTH;
    // a mosaic coming up in the middle of the floor
    if (find1 === 0 && u > cut + 0.5 && u < u0 + tu - 0.5 && Math.abs(w) < tv - 0.6) { const d = Math.hypot((u - (cut + u0 + tu) / 2) * 0.9, w); return d < 0.35 ? TILES[2] : d < 0.75 ? TILES[3] : d < 1.05 ? TILES[1] : (Math.floor(u / 0.3) + Math.floor(w / 0.3)) & 1 ? TILES[0] : TILES[1]; }
    return SUBSOIL;
  }, 0.3);
  const fl = gy(u0, 0) - deep, half = fl + deep * 0.5, sw = cut - u0 + tu;
  // (the step's a block of earth left standing)
  f.box(c.P, cut - sw / 2, (half + fl) / 2 - 0.1, 0, sw, half - fl + 0.2, tv * 2, EARTH); f.box(c.P, cut - 0.09, half - 0.02, 0, 0.2, 0.06, tv * 2 - 0.4, EARTH2); f.solid(cut - sw / 2, 0, sw / 2, tv, half, 'trench step');
  if (find1 === 1) { f.box(c.P, u0 + tu * 0.4, fl + 0.25, 0, 0.5, 0.6, tv * 1.5, 0xe4cfa4); f.box(c.P, u0 + tu * 0.1, fl + 0.2, tv * 0.35, tu * 0.9, 0.5, 0.45, 0xd8c090); }
  else if (find1 === 2) for (let i = 0; i < 5; i++) pot(f, u0 + tu * (0.05 + rnd() * 0.7), (rnd() - 0.5) * tv * 1.3, fl - 0.08, 0.24 + rnd() * 0.16, rnd() * 3);
  // pegs and string, a square metre and a half at a time
  const nu = Math.round((tu * 2) / 1.45), nv = Math.round((tv * 2) / 1.45), e = 0.28, peg = (u: number, v: number) => f.bar(c.D, [u, gy(u, v) - 0.2, v], [u, gy(u, v) + 0.36, v], 0.025, 0xff7a3c, 4), line = (a: [number, number], b: [number, number]) => f.bar(c.F ?? c.D, [a[0], gy(...a) + 0.3, a[1]], [b[0], gy(...b) + 0.3, b[1]], 0.016, CREAM, 3);
  for (let i = 0; i <= nu; i++) { const u = u0 - tu + (2 * tu * i) / nu; peg(u, -tv - e); peg(u, tv + e); line([u, -tv - e], [u, tv + e]); }
  for (let j = 0; j <= nv; j++) { const v = -tv + (2 * tv * j) / nv; peg(u0 - tu - e, v); peg(u0 + tu + e, v); line([u0 - tu - e, v], [u0 + tu + e, v]); }
  // a plank over the narrow way, and a ladder down
  const pu = cut + 0.1, ph = Math.max(gy(pu, -tv), gy(pu, tv)) + 0.09; f.box(c.P, pu, ph, 0, 0.62, 0.08, tv * 2 + 1.5, WOOD); f.surf(pu - 0.36, pu + 0.36, -tv - 0.75, tv + 0.75, () => ph + 0.05, 'plank', { deck: true, under: 0.1 });
  for (const s of [-1, 1]) f.rail([pu + s * 0.31, ph + 0.08, -tv - 0.7], [pu + s * 0.31, ph + 0.08, tv + 0.7], 'plank', 'coping');
  for (const s of [-0.2, 0.2]) f.bar(c.D, [u0 + tu * 0.75 + s, fl + 0.05, tv - 0.75], [u0 + tu * 0.75 + s, fl + deep + 0.7, tv - 0.02], 0.03, WOOD, 4);
  for (let i = 1; i < 6; i++) f.bar(c.D, [u0 + tu * 0.75 - 0.2, fl + 0.05 + (i / 6) * (deep + 0.6), tv - 0.75 + (i / 6) * 0.7], [u0 + tu * 0.75 + 0.2, fl + 0.05 + (i / 6) * (deep + 0.6), tv - 0.75 + (i / 6) * 0.7], 0.022, WOOD, 4);
  // striped poles for the photographs
  for (const [u, v] of [[u0 - tu - 0.5, -tv - 0.6], [u0 + tu * 0.2, tv - 0.3]]) for (let i = 0; i < 5; i++) { const h = v > 0 ? fl : gy(u, v); f.bar(c.D, [u, h + i * 0.36, v], [u, h + (i + 1) * 0.36, v], 0.028, i % 2 ? 0xfaf4ea : 0xe03a3a, 5); }

  // the rest of the ground: the heap at the far end, an awning with the table under it
  const far = hu - (big ? 2.6 : 1.7), hr = big ? 2.4 : 1.6;
  heap(f.sub(far, -hv + hr + 0.2, 0, gy(far, -hv + hr)), hr, hr * 0.5);
  if (big) {
    const a = f.sub(far - 0.4, hv - 2.3, 0, gy(far - 0.4, hv - 2.3)), w = 1.9, d = 1.6, H = 2.35, col = CANVAS[Math.floor(rnd() * 3)];
    for (const [u, v] of [[-w, -d], [w, -d], [w, d], [-w, d]]) { a.bar(c.P, [u, -0.3, v], [u, H, v], 0.045, STEEL, 5); a.solid(u, v, 0.08, 0.08, H, 'awning'); }
    const q = [a.p(-w - 0.25, H, -d - 0.25), a.p(w + 0.25, H, -d - 0.25), a.p(w + 0.25, H, d + 0.25), a.p(-w - 0.25, H, d + 0.25)], top = a.p(0, H + 0.75, 0);
    for (let i = 0; i < 4; i++) { const p = q[i], r = q[(i + 1) % 4]; c.P.tri(p, top, r, i % 2 ? col : 0xfffaf0); c.P.tri(p, r, top, 0xe8dcc8); }
    a.surf(-w - 0.2, w + 0.2, -d - 0.2, d + 0.2, (u, v) => H + 0.75 * (1 - Math.max(Math.abs(u) / (w + 0.25), Math.abs(v) / (d + 0.25))), 'awning', { deck: true, under: 0.1 });
    // finds, sorted on a table
    a.box(c.P, 0, 0.8, 0, 2.3, 0.07, 0.9, WOOD); for (const [u, v] of [[-1, -0.35], [1, -0.35], [1, 0.35], [-1, 0.35]]) a.bar(c.D, [u, 0, v], [u, 0.78, v], 0.03, DARK, 4); a.solid(0, 0, 1.15, 0.45, 0.84, 'finds table'); a.rail([-1.15, 0.88, 0], [1.15, 0.88, 0], 'finds table');
    for (let i = 0; i < 6; i++) if (rnd() < 0.55) pot(a, -0.95 + i * 0.38, (rnd() - 0.5) * 0.5, 0.84, 0.13 + rnd() * 0.08, 0); else a.box(c.D, -0.95 + i * 0.38, 0.88, (rnd() - 0.5) * 0.4, 0.26, 0.08, 0.2, [0xf0e6d0, 0xd8b98a, 0x9aa4c0][i % 3], rnd());
    c.crew.still('stand', Math.floor(rnd() * 4), a.p(-0.5, 0, 0.95), Math.PI - f.ang + 0.2, (t) => [0, Math.sin(t * 0.7) * 0.25]);
  }
  // barrow, buckets, and a sieve on its legs
  const b = f.sub(u0 + tu + 1.2, -tv * 0.3, rnd() * 1.2 - 0.6, gy(u0 + tu + 1.2, -tv * 0.3)); b.box(c.D, 0, 0.45, 0, 0.9, 0.3, 0.6, 0x2f9a6a); b.box(c.D, 0, 0.62, 0, 0.72, 0.1, 0.46, EARTH); b.geo(c.D, new THREE.CylinderGeometry(0.19, 0.19, 0.08, 10).rotateX(Math.PI / 2), DARK, 0.6, 0.19, 0); for (const s of [-0.26, 0.26]) { b.bar(c.D, [0.55, 0.22, s * 0.4], [-0.95, 0.55, s], 0.022, STEEL, 4); b.bar(c.D, [-0.35, 0.35, s], [-0.45, 0, s], 0.022, STEEL, 4); } b.solid(0, 0, 0.55, 0.32, 0.6, 'wheelbarrow');
  for (let i = 0; i < 4; i++) { const u = u0 - tu * 0.6 + i * 0.55 + rnd() * 0.2, v = tv + 0.75 + rnd() * 0.3; f.geo(c.D, new THREE.CylinderGeometry(0.17, 0.13, 0.3, 9), [0xffc628, 0xe03a3a, 0x2fb4ee][i % 3], u, gy(u, v) + 0.15, v); f.geo(c.D, new THREE.CylinderGeometry(0.14, 0.14, 0.02, 9), EARTH, u, gy(u, v) + 0.29, v); }
  { const u = u0 + tu + 1.2, v = tv * 0.75, g = gy(u, v); for (const [a, d] of [[-0.45, -0.3], [0.45, -0.3], [0, 0.45]]) f.bar(c.D, [u + a, g, v + d], [u, g + 1.5, v], 0.025, WOOD, 4); f.box(c.D, u, g + 0.85, v, 0.8, 0.1, 0.55, WOOD); f.box(c.D, u, g + 0.86, v, 0.7, 0.1, 0.45, 0xd8c8a8); f.solid(u, v, 0.45, 0.35, 0.95, 'sieve'); }
  // those at it: two down on their knees in the trench, one filling the barrow
  const pose = (p: 'kneel' | 'shovel', u: number, v: number, h: number, yaw: number, k: number) => c.crew.still(p, Math.floor(rnd() * 4), f.p(u, h, v), yaw - f.ang, p === 'kneel' ? (t) => [Math.sin(t * 3 + k) * 0.012, Math.sin(t * 0.5 + k) * 0.22] : (t) => [0, Math.sin(t * 1.3 + k) * 0.35]);
  pose('kneel', u0 + tu * 0.45, -tv * 0.4, fl, rnd() * TAU, 0); pose('kneel', u0 + tu * 0.1, tv * 0.35, fl, rnd() * TAU, 2); pose('shovel', u0 + tu + 1.4, -tv * 0.3 - 1.1, gy(u0 + tu + 1.4, -tv * 0.3 - 1.1), 0.2, 1);
  if (big) pose('kneel', u0 - tu * 0.7, tv * 0.2, gy(u0 - tu * 0.7, 0) - deep * 0.5, rnd() * TAU, 4);
  f.keep(hu, hv, 'archaeological dig');
  count(c, 'digs');
}

/** a jar, standing or on its side */
function pot(f: Frame, u: number, v: number, h: number, r: number, turn: number) {
  const g = new THREE.LatheGeometry([[0, 0], [r * 0.45, 0], [r, r * 0.9], [r * 0.85, r * 1.7], [r * 0.4, r * 2.1], [r * 0.52, r * 2.4]].map(([x, y]) => new THREE.Vector2(x, y)), 9);
  if (turn > 1.6) g.rotateZ(1.3); g.computeVertexNormals();
  f.geo(f.k.D, g, turn % 1 < 0.6 ? POT : 0xe0905a, u, h + (turn > 1.6 ? r * 0.5 : 0), v, turn);
}
