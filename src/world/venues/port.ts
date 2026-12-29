import * as THREE from 'three';
import { minRect, pointInRing } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import type { Structure } from '../../geo/mapdata';
import { Oriented, Rail, WallSeg } from '../collision';
import { clamp, mulberry32 } from '../../core/math';
import { V, along, at01, clear, drum, feats, hoop, inside, lengthOf, spring } from './common';
import { CREAM, DARK, INKY, PAL, STEEL, TAU, areaOf, count, stands, Frame, type Ctx } from './kit';
import { pathOf } from './fleet';

// Docks and heavy industry: stacks of containers to climb and jump between, the big cranes along the
// quay, carriers trundling round with a box on their back, storage tanks with a stair winding up
// them, silos, pipelines on their trestles and conveyors that carry you along.

const BOXES = [0xe8503a, 0x2f8cf0, 0xffb020, 0x2fae7a, 0x8a5ae8, 0xff7ac0, 0x24b8c8, 0xd8d0e8], RED = 0xe83a4a, YEL = 0xffc628, BL = 12.2, BW = 2.44, BH = 2.6, /** between one container and the next, end to end and side to side */ END = 0.24, GAP = 0.12;

export function* port(c: Ctx, seed: number): Generator<void> {
  for (const s of c.md.structures) s.done = undefined;
  let k = 0;
  for (const f of feats(c, 'tank').sort((a, b) => b.area - a.area).slice(0, 420)) { tank(c, f); if (++k % 12 === 0) yield; }
  for (const f of feats(c, 'silo').slice(0, 80)) silo(c, f);
  yield;
  yield* yards(c, seed); yield;
  pipes(c); yield;
  for (const f of feats(c, 'belt').slice(0, 30)) belt(c, f);
}

/** a storage tank: painted bands, a rail round the roof and a stair up round the outside */
function tank(c: Ctx, f: Feat) {
  const r = f.shape === 'area' ? Math.sqrt(f.area / Math.PI) : (f.w ?? 8) / 2, { x, z } = f; if (r < 1.2 || !inside(c, x, z, r + 2)) return;
  const g = c.world.terrainAt(x, z), k = at01(x, z), H = clamp(f.h ?? (r < 4 ? r * 2.2 : 7 + Math.min(r, 24) * 0.32 + k * 2), 2.5, 34); if (c.world.groundAt(x, z) - g > 1.5) return;
  const y = g - 0.3, hue = PAL[Math.floor(k * 47) % 8], n = clamp(Math.round(r * 2), 14, 30), q = c.P, cyl = (r0: number, h: number, yy: number, hex: number, open = true) => q.geo(new THREE.CylinderGeometry(r0, r0, h, n, 1, open), hex, new THREE.Matrix4().setPosition(x, yy, z));
  if (r > 5) c.ink.push({ t: 'poly', outer: Array.from({ length: 20 }, (_, i) => [x + Math.cos((i / 20) * TAU) * (r + 1.6), z + Math.sin((i / 20) * TAU) * (r + 1.6)]).flat(), fill: '#cfc6da' });
  cyl(r, H, y + H / 2, 0xf4f0fa); cyl(r + 0.03, H * 0.16, y + H * 0.8, hue); cyl(r + 0.05, 0.18, y + H, DARK); cyl(r + 0.04, 0.12, y + H * 0.42, 0xc8c0dc);
  const cone = r < 14, up = cone ? r * 0.09 : 0;
  q.geo(cone ? new THREE.ConeGeometry(r, up, n) : new THREE.CircleGeometry(r, n).rotateX(-Math.PI / 2), 0xe4def2, new THREE.Matrix4().setPosition(x, y + H + up / 2, z));
  drum(c, x, z, y, r, H + up * 0.4, 'storage tank'); hoop(c, x, y + H + 0.95, z, r - 0.12, 'tank rail', RED, r > 4 ? 0.95 : 0, 'rail', [0, r > 4 ? 0.5 : -1]);
  // the stair: once round, from the ground to the rim (it's a ramp to anything on wheels)
  if (r > 4 && H < r * 5) {
    const w = 1.3, sweep = clamp((H * 2.1) / r, 1.4, 5.7), a0 = -sweep + 0.3, m = Math.round(sweep * r / 1.6), at = (a: number, d: number, h: number) => V(x + Math.cos(a) * d, y + h, z + Math.sin(a) * d);
    let free = true; for (let i = 0; i <= 8; i++) { const p = at(a0 + (sweep * i) / 8, r + w * 0.6, 0); if (c.world.groundAt(p.x, p.z) - c.world.terrainAt(p.x, p.z) > 0.6 || !inside(c, p.x, p.z, 3)) free = false; }
    if (free) {
      for (let i = 0; i < m; i++) { const a = a0 + (sweep * i) / m, b = a0 + (sweep * (i + 1)) / m, h = (H * (i + 1)) / m, h0 = (H * i) / m; q.quad(at(a, r, h0 + 0.02), at(b, r, h), at(b, r + w, h), at(a, r + w, h0 + 0.02), i % 2 ? YEL : 0xffd860); c.D.quad(at(a, r + w, h0 - 0.18), at(a, r + w, h0 + 0.02), at(b, r + w, h), at(b, r + w, h - 0.2), 0xd89018); const p = at(a, r + w, h0 + 0.95), e = at(b, r + w, h + 0.95); c.D.bar(p, e, 0.04, RED, 4); if (i % 2 === 0) c.D.bar(at(a, r + w, h0), p, 0.03, RED, 3); c.world.addRail(new Rail(p, e, 'tank stair')); }
      const R = r + w; c.world.add({ minX: x - R, maxX: x + R, minZ: z - R, maxZ: z + R, name: 'tank stair', deck: true, under: 0.25, height: (px, pz) => { const d = Math.hypot(px - x, pz - z); if (d < r - 0.1 || d > R) return -Infinity; let a = Math.atan2(pz - z, px - x) - a0; a = ((a % TAU) + TAU) % TAU; return a > sweep ? -Infinity : y + (H * a) / sweep + 0.02; } });
    }
  }
  count(c, 'storage tanks');
}
function silo(c: Ctx, f: Feat) {
  const r = clamp(f.shape === 'area' ? Math.sqrt(f.area / Math.PI) : (f.w ?? 5) / 2, 1.2, 12), { x, z } = f, g = c.world.terrainAt(x, z), H = clamp(f.h ?? r * 5, 6, 45); if (!inside(c, x, z, r + 2) || c.world.groundAt(x, z) - g > 1.5) return;
  c.P.geo(new THREE.CylinderGeometry(r, r, H, 16, 1, true), 0xe0daf0, new THREE.Matrix4().setPosition(x, g + H / 2 - 0.3, z)); for (let k = 1; k < 5; k++) c.D.geo(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.14, 16, 1, true), 0xa8a0c8, new THREE.Matrix4().setPosition(x, g + (H * k) / 5, z));
  c.P.geo(new THREE.ConeGeometry(r * 1.05, r * 0.7, 16), [0xff8a34, 0x2f8cf0, 0x3ac87a][Math.floor(at01(x, z) * 3)], new THREE.Matrix4().setPosition(x, g + H + r * 0.33 - 0.3, z)); drum(c, x, z, g, r, H, 'silo'); hoop(c, x, g + H, z, r, 'silo rim', RED, 0, 'coping'); count(c, 'silos');
}

function pipes(c: Ctx) {
  let left = 9000;
  for (const f of feats(c, 'pipe').filter((f) => f.sub !== 'buried').sort((a, b) => lengthOf(b.pts) - lengthOf(a.pts))) {
    if ((left -= lengthOf(f.pts)) < 0) break;
    const q = along(f.pts, 7), n = 1 + Math.floor(at01(f.x, f.z) * 3), hue = [0x3ac87a, YEL, 0x2f8cf0, RED][Math.floor(at01(f.z, f.x) * 4)];
    const over = q.map((p) => (!isNaN(c.world.waterAt(p.x, p.z)) ? c.world.waterAt(p.x, p.z) + 2.2 : c.roads.clearance(p.x, p.z, true) < 2 ? c.world.terrainAt(p.x, p.z) + 5.6 : c.world.terrainAt(p.x, p.z) + 0.75));
    for (let i = 0; i + 1 < q.length; i++) {
      const a = q[i], b = q[i + 1]; if (c.world.groundAt(a.x, a.z) > over[i] + 0.6 || c.world.groundAt(b.x, b.z) > over[i + 1] + 0.6 || !inside(c, a.x, a.z, 6) || !inside(c, b.x, b.z, 6) || c.world.insideBuilding(a.x, over[i], a.z) || c.world.insideBuilding(b.x, over[i + 1], b.z)) continue;
      for (let k = 0; k < n; k++) { const o = (k - (n - 1) / 2) * 0.95, P = (p: typeof a, h: number) => V(p.x - Math.sin(p.a) * o, h, p.z + Math.cos(p.a) * o), A = P(a, over[i]), B = P(b, over[i + 1]); c.P.bar(A, B, 0.36, k ? 0xe8e4f4 : hue, 9); c.world.addClearRail(new Rail(A.clone().setY(A.y + 0.38), B.clone().setY(B.y + 0.38), 'pipeline')); if (i % 3 === 0) c.D.bar(A, A.clone().lerp(B, 0.05), 0.46, STEEL, 9); }
      const L = Math.hypot(b.x - a.x, b.z - a.z), ang = Math.atan2(b.z - a.z, b.x - a.x), lo = Math.min(over[i], over[i + 1]);
      if (lo - c.world.terrainAt(a.x, a.z) < 1.4 && Math.abs(over[i] - over[i + 1]) < 1.5) c.world.add(new Oriented(a.x, a.z, ang, lo - 0.5, 0, L, -n * 0.48, n * 0.48, (u) => 0.86 + ((over[i + 1] - over[i]) * u) / L, 'pipeline'));
      const y = Math.max(c.world.terrainAt(a.x, a.z), -1e3) - 0.4; for (const s of [-1, 1]) c.D.bar(V(a.x - Math.sin(a.a) * s * n * 0.5, y, a.z + Math.cos(a.a) * s * n * 0.5), V(a.x - Math.sin(a.a) * s * n * 0.5, over[i] - 0.3, a.z + Math.cos(a.a) * s * n * 0.5), 0.09, INKY, 4);
    }
    count(c, 'pipelines');
  }
}

/** a belt climbing on trestles, moving under your feet */
function belt(c: Ctx, f: Feat) {
  const q = along(f.pts, 9), n = q.length; if (n < 3) return;
  const g = q.map((p) => { const w = c.world.waterAt(p.x, p.z); return isNaN(w) ? c.world.terrainAt(p.x, p.z) : w; }), y = q.map((_p, i) => g[i] + 0.9 + Math.min(7, i * 1.5, (n - 1 - i) * 2.2 + 3.5)), v = 3.4;
  for (let i = 0; i + 1 < n; i++) {
    const a = q[i], b = q[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), ang = Math.atan2(b.z - a.z, b.x - a.x), P = (p: typeof a, o: number, h: number) => V(p.x - Math.sin(ang) * o, h, p.z + Math.cos(ang) * o);
    c.P.quad(P(a, -0.9, y[i]), P(a, 0.9, y[i]), P(b, 0.9, y[i + 1]), P(b, -0.9, y[i + 1]), i % 2 ? DARK : 0x4a4478); c.P.quad(P(b, -0.9, y[i + 1] - 0.2), P(b, 0.9, y[i + 1] - 0.2), P(a, 0.9, y[i] - 0.2), P(a, -0.9, y[i] - 0.2), INKY);
    for (const s of [-1, 1]) { const A = P(a, s * 1.05, y[i] + 0.12), B = P(b, s * 1.05, y[i + 1] + 0.12); c.P.bar(A, B, 0.16, YEL, 5); c.world.addRail(new Rail(A.clone().setY(A.y + 0.18), B.clone().setY(B.y + 0.18), 'conveyor')); if (y[i] - g[i] > 1.2) c.P.bar(P(a, s * 1.6, g[i] - 0.5), P(a, s * 0.9, y[i] - 0.2), 0.12, 0xc85a3a, 4); }
    c.world.add(Object.assign(new Oriented(a.x, a.z, ang, y[i], 0, L, -1, 1, (u) => ((y[i + 1] - y[i]) * u) / L, 'conveyor', false, true), { under: 0.3 }));
    c.fleet.belts.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, w: 1, v, y: (k) => y[i] + (y[i + 1] - y[i]) * k });
    for (let k = 1; k < 3; k++) { const p = P(a, 0, 0).lerp(P(b, 0, 0), k / 3); c.D.geo(new THREE.ConeGeometry(0.5, 0.35, 6), 0x8a6a4a, new THREE.Matrix4().setPosition(p.x, y[i] + ((y[i + 1] - y[i]) * k) / 3 + 0.15, p.z)); }
  }
  count(c, 'conveyors');
}

function* yards(c: Ctx, seed: number): Generator<void> {
  const cranes = c.md.structures.filter((s) => s.kind === 'crane' && /gantry|portal|quay|container|ship/.test(s.sub ?? '') && inside(c, s.x, s.z, 8)), areas = feats(c, 'yard').sort((a, b) => b.area - a.area);
  // (an industrial estate with cranes like those in it is a yard too, whatever it's called)
  for (const a of c.md.areas) if (a.kind === 'industrial' && !areas.some((q) => pointInRing(a.outer[0], a.outer[1], q.pts)) && cranes.filter((s) => pointInRing(s.x, s.z, a.outer)).length > 1) areas.push({ kind: 'yard', sub: 'cranes', shape: 'area', pts: a.outer, holes: a.holes, x: 0, z: 0, area: areaOf({ outer: a.outer }), cut: [false, false], t: {} });
  // (two mapped on top of one another are one)
  const up: Structure[] = []; for (const s of cranes.slice(0, 80)) { if (!up.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 14)) { crane(c, s); up.push(s); } s.done = true; }
  yield;
  let left = 3600;
  for (const f of areas) { if (f.area < 2500 || left <= 0) continue; for (const n of stacks(c, f, seed, left)) { left -= n; yield; } }
}

/** a gantry over the stacks, or the big sort with its boom out over the water */
function crane(c: Ctx, s: Structure) {
  const m = s.outer ? minRect(s.outer) : { cx: s.x, cz: s.z, ang: at01(s.x, s.z) * 3, hl: 14, hw: 6 }, y = c.world.terrainAt(s.x, s.z), wet = (x: number, z: number) => !isNaN(c.world.waterAt(x, z));
  if (c.world.groundAt(s.x, s.z) - y > 2) return;
  const f0 = new Frame(c, m.cx, m.cz, m.ang, y), near = [0, 1, 2, 3].map((k) => { const a = (k * Math.PI) / 2, r = Math.min(k % 2 ? m.hw : m.hl, 30) + (Math.max(m.hl, m.hw) > 20 ? 34 : 14), p = f0.p(Math.cos(a) * r, 0, Math.sin(a) * r); return wet(p.x, p.z); }), way = near.indexOf(true);
  if (way >= 0 && Math.max(m.hl, m.hw) > 9) {
    const f = new Frame(c, m.cx, m.cz, m.ang + (way * Math.PI) / 2, y), hu = Math.min(way % 2 ? m.hw : m.hl, 14), hv = Math.min(way % 2 ? m.hl : m.hw, 12), H = clamp(s.height > 34 ? s.height * 0.62 : 32, 24, 46), P = c.P, hue = [0x2f8cf0, RED, 0x3ac87a][Math.floor(at01(m.cx, m.cz) * 3)], back = -hu - 12, out = hu + 40;
    for (const u of [-hu, hu]) for (const v of [-hv, hv]) { f.box(P, u, H / 2, v, 1.3, H, 1.3, hue); f.solid(u, v, 0.8, 0.8, H, 'quay crane'); f.box(P, u, 0.7, v, 3, 1.4, 1.8, INKY); }
    for (const u of [-hu, hu]) { f.box(P, u, H * 0.34, 0, 1.1, 1.3, hv * 2, hue); f.box(P, u, H, 0, 1.3, 1.6, hv * 2 + 1.3, hue); } for (const v of [-hv, hv]) { f.box(P, 0, H * 0.34, v, hu * 2, 1.3, 1.1, hue); f.bar(P, [-hu, H * 0.36, v], [hu, H, v], 0.4, hue, 4); }
    // the boom: a deck out over the ship, with rails along it and stays up to the mast
    f.box(P, (back + out) / 2, H + 1.6, 0, out - back, 1.5, 0.9, CREAM); f.box(P, (back + out) / 2, H + 2.45, 0, out - back, 0.16, 3, STEEL); f.surf(back, out, -1.5, 1.5, () => H + 2.53, 'crane boom', { deck: true, under: 0.3 });
    for (const v of [-1.5, 1.5]) { f.rail([back, H + 3.4, v], [out, H + 3.4, v], 'crane boom'); f.bar(P, [back, H + 3.4, v], [out, H + 3.4, v], 0.07, RED, 4); for (let u = back; u <= out; u += 5) f.bar(c.D, [u, H + 2.5, v], [u, H + 3.4, v], 0.05, RED, 3); }
    for (const v of [-hv * 0.5, hv * 0.5]) f.bar(P, [hu - 3, H, v], [hu - 6, H + 17, 0], 0.45, hue, 4);
    for (const u of [out - 6, hu + 14, back + 2]) { f.bar(P, [hu - 6, H + 17, 0], [u, H + 2.5, 0], 0.09, INKY, 3); f.rail([hu - 6, H + 17.1, 0], [u, H + 2.7, 0], 'crane stay', 'wire'); }
    f.box(P, back + 6, H + 5, 0, 8, 4.4, 5, CREAM); f.box(P, back + 6, H + 5.4, 0, 8.05, 1, 5.05, hue); f.surf(back + 2, back + 10, -2.5, 2.5, () => H + 7.2, 'crane house', { deck: true, under: 4.5 });
    const t = hu + 6 + at01(m.cz, m.cx) * 26, h = 9 + at01(m.cx, m.cz, 2) * 14; f.box(P, t, H + 0.6, 0, 3, 1, 4, YEL); for (const v of [-1.5, 1.5]) f.bar(c.D, [t, H, v], [t, h + BH, v], 0.05, INKY, 3); f.box(P, t, h + BH + 0.2, 0, 2.6, 0.4, 7, YEL); f.box(P, t, h + BH / 2, 0, BW, BH, BL, BOXES[Math.floor(at01(m.cx, m.cz, 3) * 8)]); f.surf(t - BW / 2, t + BW / 2, -BL / 2, BL / 2, () => h + BH, 'hanging container', { deck: true, under: BH });
    for (const u of [0, hu * 0.5, -hu * 0.4, hu * 0.25]) { const p = f.p(u, 0, 0); if (spring(c, p.x, p.z, 4.4, f.base + H + 2.53, 0.5, f.ang + Math.PI / 2)) break; } count(c, 'quay cranes');
  } else {
    const long = Math.max(m.hl, m.hw), f = new Frame(c, m.cx, m.cz, m.ang + (m.hl >= m.hw ? 0 : Math.PI / 2), y), hu = clamp(long, 8, 26), hv = clamp(Math.min(m.hl, m.hw), 3, 8), H = clamp(s.height < 30 ? s.height : 18, 12, 24), P = c.P, hue = YEL;
    for (const u of [-hu, hu]) { for (const v of [-hv, hv]) { f.bar(P, [u, -0.3, v], [u, H, v * 0.6], 0.42, hue, 4); f.solid(u, v, 0.6, 0.6, 3, 'gantry crane'); f.box(P, u, 0.5, v, 1.2, 1, 2.2, INKY); } f.box(P, u, 1.3, 0, 0.8, 0.9, hv * 2, hue); }
    for (const v of [-hv * 0.6, hv * 0.6]) { f.box(P, 0, H + 0.6, v, hu * 2 + 3, 1.3, 0.8, hue); f.rail([-hu - 1.5, H + 1.3, v], [hu + 1.5, H + 1.3, v], 'gantry crane', 'coping'); }
    f.surf(-hu - 1.5, hu + 1.5, -hv * 0.6 - 0.4, hv * 0.6 + 0.4, (_u, v) => (Math.abs(Math.abs(v) - hv * 0.6) < 0.42 ? H + 1.25 : -Infinity), 'gantry crane', { deck: true, under: 1.3 });
    const u = (at01(s.x, s.z) - 0.5) * hu; f.box(P, u, H + 1.8, 0, 4, 1.5, hv * 1.3, CREAM); f.box(P, u, H - 1.5, hv * 0.4, 1.8, 2, 1.8, 0x2f8cf0); count(c, 'gantry cranes');
  }
}
/** blocks of containers in rows with lanes between, their heights in steps you can get up */
function* stacks(c: Ctx, f: Feat, seed: number, left: number): Generator<number> {
  const m = minRect(f.pts), rnd = mulberry32(seed ^ Math.round(f.pts[0] * 3 + f.pts[1])), v = { outer: f.pts, holes: f.holes }, g = new Frame(c, m.cx, m.cz, m.ang, 0), bays = 4, rows = 5, bu = (bays * (BL + END)) / 2, bv = (rows * (BW + GAP)) / 2, blocks: { u: number; v: number }[] = [];
  c.ink.push({ t: 'poly', outer: f.pts, holes: f.holes, fill: '#b4acc4' });
  // (sidings run through most yards: nothing's stacked on the tracks)
  const rails = c.md.railways.filter((r) => !r.tunnel).flatMap((r) => along(r.pts, 6)).filter((p) => pointInRing(p.x, p.z, f.pts)), onTrack = (u: number, w: number) => rails.some((p) => { const dx = p.x - m.cx, dz = p.z - m.cz; return Math.abs(dx * g.c + dz * g.s - u) < bu + 5.5 && Math.abs(-dx * g.s + dz * g.c - w) < bv + 2.6; });
  let n = 0;
  const spots: [number, number, number][] = [], cr = c.md.structures.filter((s) => s.done).map((s) => { const dx = s.x - m.cx, dz = s.z - m.cz; return [dx * g.c + dz * g.s, -dx * g.s + dz * g.c]; });
  for (let u = -m.hl + bu + 5; u < m.hl - bu; u += bu * 2 + 11) for (let w = -m.hw + bv + 4; w < m.hw - bv; w += bv * 2 + 9) { const p = g.p(u, 0, w); if (pointInRing(p.x, p.z, f.pts)) spots.push([u, w, Math.min(160, ...cr.map(([a, b]) => Math.hypot(a - u, b - w))) + at01(u, w) * 90]); }
  for (const [u, w] of spots.sort((a, b) => a[2] - b[2])) {
    if (n >= left) break;
    if (onTrack(u, w)) continue;
    const p = g.p(u, 0, w), at = { x: p.x, z: p.z, ang: m.ang, hu: bu, hv: bv }, base = stands(c, v, at, { slope: 1.6, road: 1, gap: 2 }); if (base === null) continue;
    // (room to skate all the way round: up against a building there'd be a corner to be caught in)
    if ([0.8, 1.7].some((d) => { for (let k = 0; k < 72; k++) { const a = (k / 72) * Math.PI * 2, r = 1 / Math.max(Math.abs(Math.cos(a)) / (bu + d), Math.abs(Math.sin(a)) / (bv + d)), y = g.p(u + Math.cos(a) * r, 0, w + Math.sin(a) * r); if (c.world.groundAt(y.x, y.z) - c.world.terrainAt(y.x, y.z) > 0.3) return true; } return false; })) continue;
    c.used.push(at); blocks.push({ u, v: w }); const q = new Frame(c, p.x, p.z, m.ang, base); let made = 0;
    const top = 1 + Math.floor(rnd() * 4.4), end = rnd() < 0.5 ? 1 : -1, z0 = (rnd() - 0.5) * bv, ramp = clamp(Math.floor((z0 + bv) / (BW + GAP)), 0, rows - 1);
    // (one row in some blocks is open from end to end: a tunnel, never a box with one way in)
    const tunnel = rnd() < 0.4 ? (ramp + 2 + Math.floor(rnd() * 2)) % rows : -1;
    // lower towards one end: that's the way up. Only the lowest end may have a gap in it, where it's
    // open to the yard: nowhere inside a block is there a hole to fall down
    const hs = Array.from({ length: bays }, (_, i) => Array.from({ length: rows }, () => { const step = end > 0 ? i : bays - 1 - i; return Math.max(step ? 1 : 0, Math.min(top, step + 1) - (rnd() < 0.25 ? 1 : 0)); }));
    if (tunnel >= 0) for (let i = 0; i < bays; i++) hs[i][tunnel] = Math.max(1, hs[i][tunnel]);
    { const i = end > 0 ? 0 : bays - 1; hs[i][ramp] = Math.max(1, hs[i][ramp]); } // (the ramp has to go up to something)
    const H = (i: number, j: number) => (i < 0 || j < 0 || i >= bays || j >= rows ? 0 : hs[i][j]), U = (i: number) => -bu + i * (BL + END), Z = (j: number) => -bv + j * (BW + GAP);
    for (let i = 0; i < bays; i++) for (let j = 0; j < rows; j++) {
      const h = hs[i][j], cu = (U(i) + U(i + 1)) / 2, cv = (Z(j) + Z(j + 1)) / 2, hu = (BL + END) / 2, hv = (BW + GAP) / 2; if (!h) continue;
      for (let k = 0; k < h; k++) {
        const hex = BOXES[Math.floor(rnd() * 8)], y = k * BH, open = k === 0 && j === tunnel; made++;
        if (open) {
          for (const e of [-1, 1]) q.box(c.P, cu, y + BH / 2, cv + e * (BW / 2 - 0.05), BL + END, BH, 0.1, hex); q.box(c.P, cu, y + BH - 0.05, cv, BL + END, 0.1, BW, hex); q.box(c.P, cu, y + 0.02, cv, BL + END, 0.04, BW - 0.2, dim(hex));
          q.box(c.G, cu, BH - 0.14, cv, BL * 0.7, 0.05, 0.16, 0xfff2b8); for (const e of [-1, 1]) q.box(c.G, cu, 0.5, cv + e * (BW / 2 - 0.12), BL - 0.6, 0.06, 0.03, [0xff3fa4, 0x22e4ff, 0xffd23a][i % 3]);
          for (const e of [-1, 1]) if (!H(i + e, j)) { q.box(c.P, cu + e * (BL / 2 + 0.05), BH / 2, cv + BW / 2 + 0.55, 0.1, BH - 0.2, 1.1, hex); q.box(c.P, cu + e * (BL / 2 + 0.05), BH - 0.02, cv, 0.12, 0.2, BW, YEL); }
          for (const e of [-1, 1]) q.surf(cu - hu, cu + hu, Math.min(cv + e * (hv - 0.16), cv + e * hv), Math.max(cv + e * (hv - 0.16), cv + e * hv), () => h * BH, 'container');
          q.surf(cu - hu, cu + hu, cv - hv, cv + hv, () => h * BH, 'container', { deck: true, under: (h - 1) * BH + 0.12 });
        } else {
          q.box(c.P, cu, y + BH / 2, cv, BL, BH - 0.04, BW, hex);
          for (const e of [-1, 1]) { if (H(i, j + e) <= k) for (let r = 0; r < 5; r++) q.box(c.D, cu - BL / 2 + 1.2 + r * 2.45, y + BH / 2, cv + e * (BW / 2 + 0.02), 0.5, BH - 0.4, 0.05, dim(hex)); if (H(i + e, j) <= k) for (const o of [-0.62, 0, 0.62]) q.box(c.D, cu + e * (BL / 2 + 0.02), y + BH / 2, cv + o, 0.05, BH - 0.35, 0.1, o ? STEEL : DARK); }
        }
      }
      // (solid right up to the next one, so there's no slot between two to drop into)
      if (j !== tunnel) q.solid(cu, cv, hu, hv, h * BH, 'container');
      // the dark between them
      if (H(i + 1, j)) q.box(c.P, U(i + 1), (Math.min(h, H(i + 1, j)) * BH) / 2 - 0.08, cv, END + 0.02, Math.min(h, H(i + 1, j)) * BH - 0.16, BW * 0.96, DARK);
      if (H(i, j + 1)) q.box(c.P, cu, (Math.min(h, H(i, j + 1)) * BH) / 2 - 0.08, Z(j + 1), BL * 0.99, Math.min(h, H(i, j + 1)) * BH - 0.16, GAP + 0.02, DARK);
      // edges to grind wherever it stands above what's beside it
      for (const e of [-1, 1]) { if (H(i, j + e) < h) q.rail([cu - hu, h * BH + 0.05, cv + e * hv], [cu + hu, h * BH + 0.05, cv + e * hv], 'container', 'coping'); if (H(i + e, j) < h) q.rail([cu + e * hu, h * BH + 0.05, cv - hv], [cu + e * hu, h * BH + 0.05, cv + hv], 'container', 'coping'); }
    }
    // and faces to ride: a face goes on for as long as there's a container that high in the row, over whatever's lower beside it
    const wall = (a: [number, number], b: [number, number], lo: number, hi: number, nu: number, nv: number) => { const A = q.p(a[0], 0, a[1]), B = q.p(b[0], 0, b[1]), n = q.p(nu, 0, nv).sub(q.p(0, 0, 0)); c.world.addWall(new WallSeg(A.x, A.z, B.x, B.z, base + lo * BH, base + hi * BH, -(B.z - A.z) * n.x + (B.x - A.x) * n.z > 0 ? 1 : -1, 'container')); };
    for (const e of [-1, 1]) {
      for (let j = 0; j < rows; j++) for (let l = 1; l <= 5; l++) for (let i = 0; i < bays; i++) { const on = (x: number) => x >= 0 && x < bays && H(x, j) >= l && H(x, j + e) < l; if (!on(i) || on(i - 1)) continue; let z = i; while (on(z + 1)) z++; let lo = 0; for (let x = i; x <= z; x++) lo = Math.max(lo, H(x, j + e)); const v = Z(j + (e > 0 ? 1 : 0)); wall([U(i), v], [U(z + 1), v], lo, l, 0, e); }
      for (let i = 0; i < bays; i++) for (let l = 1; l <= 5; l++) for (let j = 0; j < rows; j++) { const on = (x: number) => x >= 0 && x < rows && H(i, x) >= l && H(i + e, x) < l && !(l === 1 && x === tunnel); if (!on(j) || on(j - 1)) continue; let z = j; while (on(z + 1)) z++; const u = U(i + (e > 0 ? 1 : 0)); if (Z(z + 1) - Z(j) > 4) wall([u, Z(j)], [u, Z(z + 1)], l - 1, l, e, 0); }
    }
    // a plank up onto the low end
    const ru = -end * (bu + 2.6); q.surf(Math.min(ru - 2.6, ru + 2.6), Math.max(ru - 2.6, ru + 2.6), z0 - 1.1, z0 + 1.1, (x) => BH * clamp(0.5 + ((x - ru) * end) / 5.2, 0, 1), 'loading ramp'); { const A = q.p(ru - end * 2.6, 0, z0 - 1.1), B = q.p(ru - end * 2.6, 0, z0 + 1.1), C = q.p(ru + end * 2.6, BH, z0 + 1.1), E = q.p(ru + end * 2.6, BH, z0 - 1.1); c.P.quad(...((end > 0 ? [A, B, C, E] : [B, A, E, C]) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), YEL); c.P.quad(...((end > 0 ? [E, C, B, A] : [C, E, A, B]) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]), INKY); }
    q.keep(bu + 1, bv + 1, 'container yard'); n += made; count(c, 'containers', made); yield made;
  }
  // carriers going round the blocks
  c.fleet.kind('carrier', { name: 'container carrier', body: { wid: 3, len: 14.4, high: 4.1 }, tops: [{ x: 0, z: -0.3, hx: 1.25, hz: 6.2, h: 4.1, under: 3 }], paint(q) { q.box(2.9, 0.7, 14.2, 0, 1.05, 0, 0xffffff); q.box(2.95, 0.2, 14.25, 0, 0.75, 0, RED); q.box(BW, BH, BL, 0, 2.75, -0.3, BOXES[1]); for (const s of [-1, 1]) { for (let k = 0; k < 4; k++) q.box(0.05, BH - 0.4, 0.5, s * (BW / 2 + 0.02), 2.75, -4.5 + k * 2.8, dim(BOXES[1])); for (const w of [-5, -3.4, 3.4, 5]) q.geo(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 12).rotateZ(Math.PI / 2), DARK, new THREE.Matrix4().setPosition(s * 1.25, 0.62, w)); q.box(0.5, 0.25, 0.1, s, 1.1, 7.1, 0xfff2a0); } } });
  blocks.slice(0, 40).forEach((b, i) => {
    if (i % 3) return; const du = bu + 5.2, dv = bv + 4.4, pts: THREE.Vector3[] = [], cx = 4;
    for (const [u, w, a] of [[du - cx, dv - cx, 0], [-du + cx, dv - cx, 1], [-du + cx, -dv + cx, 2], [du - cx, -dv + cx, 3]] as const) for (let k = 0; k <= 4; k++) { const t = (a + k / 4) * (Math.PI / 2), p = g.p(b.u + u + Math.cos(t) * cx, 0, b.v + w + Math.sin(t) * cx); pts.push(V(p.x, c.world.terrainAt(p.x, p.z) + 0.02, p.z)); }
    if (pts.every((p) => clear(c, p.x, p.z, 0.4, 8) && pointInRing(p.x, p.z, f.pts))) { const l = pathOf(pts, (_i, bend) => (bend > 0.02 ? 4 : 8), { closed: true }); c.fleet.run('carrier', l, rnd()); }
  });
  if (n) count(c, 'container yards');
}
const dim = (h: number) => { const f = 0.78; return (Math.round(((h >> 16) & 255) * f) << 16) | (Math.round(((h >> 8) & 255) * f) << 8) | Math.round((h & 255) * f); };
