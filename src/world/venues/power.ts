import * as THREE from 'three';
import { minRect, pointInRing } from '../../geo/geom';
import type { Feat } from '../../geo/features';
import { metres } from '../../geo/features';
import { Rail } from '../collision';
import { clamp, mulberry32 } from '../../core/math';
import { V, at01, cable, clear, drum, feats, inside, lattice, lengthOf, spring } from './common';
import { CONC, CREAM, DARK, INKY, STEEL, TAU, areaOf, count, find, Frame, type Ctx } from './kit';

// Electricity: pylons striding across the country with their wires to grind from one to the next,
// poles along the lanes, wind turbines you can be thrown up onto, solar farms (row upon row of
// ramps) and substations.

const GALV = 0xc4bcdc, RED = 0xe83a4a, WHITE = 0xfaf6ff, PANEL = 0x2f56c8, PANEL2 = 0x3f74e8;

export function* power(c: Ctx, seed: number): Generator<void> {
  lines(c); yield;
  let i = 0; for (const f of feats(c, 'turbine')) { turbine(c, f, i++, seed); if (i % 8 === 0) yield; }
  yield;
  // (a plant with its rows mapped one by one is built from those)
  const rows = feats(c, 'solar', /^generator$/).filter((f) => f.shape === 'area');
  for (const f of rows.slice(0, 500)) table(c, f);
  for (const f of feats(c, 'solar', /^plant$/)) if (f.shape === 'area' && !rows.some((r) => pointInRing(r.x, r.z, f.pts))) { yield; farm(c, f); }
  yield;
  for (const f of feats(c, 'substation').sort((a, b) => b.area - a.area).slice(0, 8)) substation(c, f, seed);
}

interface Mast { x: number; z: number; y: number; /** the way its arms point */ a: number; H: number; big: boolean; up: boolean }
function lines(c: Ctx) {
  const masts = new Map<string, Mast>(), key = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;
  let thrown = 0;
  for (const f of feats(c, 'wires').sort((a, b) => a.sub.length - b.sub.length)) {
    const p = f.pts, n = p.length / 2, big = f.sub === 'line', kv = (metres(f.t.voltage) ?? (big ? 110000 : 10000)) / 1000, span = lengthOf(p) / Math.max(1, n - 1), H = big ? clamp(18 + kv * 0.045 + span * 0.04, 20, 46) : 9.5;
    // what it hangs from, at each corner of the line
    const at = Array.from({ length: n }, (_, i): Mast => {
      const x = p[i * 2], z = p[i * 2 + 1], k = key(x, z), had = masts.get(k); if (had) return had;
      const q = (j: number) => Math.atan2(p[j * 2 + 3] - p[j * 2 + 1], p[j * 2 + 2] - p[j * 2]), a0 = q(Math.max(0, i - 1)), a1 = q(Math.min(n - 2, i)), end = (i === 0 && f.cut[0]) || (i === n - 1 && f.cut[1]);
      const m: Mast = { x, z, y: c.world.terrainAt(x, z), a: Math.atan2(Math.sin(a0) + Math.sin(a1), Math.cos(a0) + Math.cos(a1)) + Math.PI / 2, H, big, up: !end };
      masts.set(k, m);
      if (!end && inside(c, x, z, 3)) {
        if (big) { pylon(c, m, kv); if (thrown < 14 && (masts.size % 3 === 1 || n < 4) && spring(c, x, z, 9, m.y + H * 0.6 + 0.2, 1.8, m.a + Math.PI / 2)) thrown++; }
        else pole(c, m);
      }
      return m;
    });
    for (let i = 0; i + 1 < n; i++) {
      const a = at[i], b = at[i + 1], L = Math.hypot(a.x - b.x, a.z - b.z), sag = Math.min(L * 0.026, 4.5); if (L < 3) continue;
      const tip = (m: Mast, off: number, k: number) => V(m.x + Math.cos(m.a) * off, m.y + m.H * k, m.z + Math.sin(m.a) * off), turn = Math.cos(a.a - b.a) < 0 ? -1 : 1;
      if (big && a.big && b.big) {
        const w = arm(H);
        for (const s of [-1, 1]) for (const [k, q] of [[0.6, 1], [0.78, 0.8], [0.94, 0.6]] as const) cable(c, tip(a, s * w * q, k).add(V(0, -1.3, 0)), tip(b, s * turn * w * q, k).add(V(0, -1.3, 0)), sag, 0.035, INKY, k < 0.7 ? 'power line' : '', 7);
        cable(c, tip(a, 0, 1.05), tip(b, 0, 1.05), sag * 0.7, 0.03, INKY, 'power line', 7);
      } else for (const s of [-0.8, 0, 0.8]) cable(c, tip(a, s, a.big ? 0.6 : 1), tip(b, s * turn, b.big ? 0.6 : 1), Math.min(sag, 1.2), 0.025, INKY, s ? '' : 'power line', 6);
    }
  }
}
const arm = (H: number) => H * 0.17;
function pylon(c: Ctx, m: Mast, kv: number) {
  const { P } = c, { x, z, y, H } = m, w = clamp(H * 0.15, 3, 6.5), yaw = m.a, co = Math.cos(yaw), si = Math.sin(yaw), at = (u: number, h: number, v = 0) => V(x + u * co - v * si, y + h, z + u * si + v * co);
  if (c.world.groundAt(x, z) - y > 1) return;
  lattice(P, x, z, y - 0.5, y + H * 0.56, w, 1.7, yaw, GALV, 0.1, 5); lattice(P, x, z, y + H * 0.56, y + H, 1.7, 0.9, yaw, GALV, 0.08, 3);
  P.bar(at(0, H), at(0, H * 1.05), 0.1, GALV, 4);
  for (const [k, q] of [[0.6, 1], [0.78, 0.8], [0.94, 0.6]] as const) for (const s of [-1, 1]) {
    const L = arm(H) * q, tip = at(s * L, H * k); for (const v of [-0.6, 0.6]) { P.bar(at(s * 0.7, H * k, v), tip, 0.07, GALV, 4); P.bar(at(s * 0.7, H * k + 1.5, v), tip, 0.05, GALV, 3); }
    for (let i = 0; i < 3; i++) P.bar(tip.clone().setY(tip.y - 0.25 - i * 0.34), tip.clone().setY(tip.y - 0.5 - i * 0.34), 0.13, i % 2 ? 0x8a5ae8 : 0x24c8bc, 6);
    c.world.addRail(new Rail(at(s * 0.8, H * k + 0.1), tip.clone().setY(tip.y + 0.1), 'pylon arm'));
  }
  // legs you can't skate through, and a platform to land on
  for (const u of [-1, 1]) for (const v of [-1, 1]) { const q = at((u * w) / 2, 0, (v * w) / 2); drum(c, q.x, q.z, y - 0.5, 0.35, 4, 'pylon', false); }
  const f = new Frame(c, x, z, yaw, y + H * 0.6); f.box(P, 0, 0.06, 0, 3.6, 0.14, 3.6, 0xffc628); f.surf(-1.8, 1.8, -1.8, 1.8, () => 0.13, 'pylon platform', { deck: true, under: 0.15 });
  if (kv > 200) for (const k of [0.3, 0.45]) P.bar(at(-w * 0.35, H * k), at(w * 0.35, H * k), 0.09, RED, 4);
  count(c, 'pylons');
}
function pole(c: Ctx, m: Mast) {
  const { x, z, y, H } = m, g = c.world.groundAt(x, z); if (g - y > 1 || c.roads.clearance(x, z, true) < -0.5) return;
  const a = (u: number, h: number) => V(x + Math.cos(m.a) * u, y + h, z + Math.sin(m.a) * u);
  c.P.bar(a(0, -0.5), a(0, H + 0.3), 0.15, 0xa8704a, 6); c.P.bar(a(-1.1, H - 0.2), a(1.1, H - 0.2), 0.07, 0xa8704a, 4);
  for (const u of [-0.8, 0, 0.8]) c.D.bar(a(u, H - 0.2), a(u, H + 0.02), 0.07, 0x24c8bc, 6);
  drum(c, x, z, y, 0.2, H, 'pole', false); count(c, 'power poles');
}

function turbine(c: Ctx, f: Feat, i: number, seed: number) {
  const { x, z } = f, y = c.world.terrainAt(x, z), mw = parseFloat(f.t['generator:output:electricity'] ?? '') / (/kW/i.test(f.t['generator:output:electricity'] ?? '') ? 1000 : 1);
  if (!inside(c, x, z, 6) || c.world.groundAt(x, z) - y > 1) return;
  const small = mw < 0.05, R = clamp((metres(f.t['rotor:diameter']) ?? (small ? 8 : isFinite(mw) ? 40 * Math.sqrt(mw) + 14 : 70)) / 2, 2.5, 60), H = clamp(f.h && f.h > R * 1.3 ? f.h - (f.h > R * 2.6 ? R : 0) : R * 1.75, 9, 92), r = clamp(H * 0.032, 0.25, 2.4), k = clamp(R / 32, 0.25, 1.5);
  c.P.geo(new THREE.CylinderGeometry(r * 0.6, r, H, 14, 1, true), WHITE, new THREE.Matrix4().setPosition(x, y + H / 2 - 0.3, z)); drum(c, x, z, y - 1, r, H, 'turbine tower', !small);
  if (!small) { c.P.geo(new THREE.CylinderGeometry(r * 1.04, r * 1.05, 3, 14, 1, true), 0x3ac87a, new THREE.Matrix4().setPosition(x, y + 1.6, z)); c.P.geo(new THREE.CylinderGeometry(r * 2.2, r * 2.4, 0.7, 14), CONC, new THREE.Matrix4().setPosition(x, y + 0.05, z)); }
  // the housing on top, its nose into the wind, a deck along it with rails to grind
  const wind = ((seed % 63) / 10), g = new Frame(c, x, z, wind, y + H), hl = 4.6 * k, hw = 1.7 * k, hh = 3.1 * k;
  g.box(c.P, -0.8 * k, hh / 2, 0, hl * 2, hh, hw * 2, WHITE); g.box(c.P, -0.8 * k, hh * 0.62, 0, hl * 2 + 0.05, hh * 0.16, hw * 2 + 0.05, [0x2fb4ee, 0xff8a34, 0x3ac87a][i % 3]);
  if (!small) {
    g.surf(-0.8 * k - hl, -0.8 * k + hl, -hw, hw, () => hh, 'wind turbine', { deck: true, under: hh });
    for (const v of [-hw, hw]) g.bareRail([-0.8 * k - hl, hh + 0.75, v], [-0.8 * k + hl, hh + 0.75, v], 'turbine rail', RED);
    g.bar(c.D, [-hl, hh, 0], [-hl, hh + 1.6, 0], 0.05, DARK); g.box(c.G, -hl, hh + 1.7, 0, 0.25, 0.25, 0.25, 0xff4040);
    spring(c, x, z, r + 6, y + H + hh, 0.6, wind + Math.PI);
  }
  c.fleet.kind('rotor', { name: 'blade', paint(q) {
    // one metre long, to be scaled: three blades with a twist, red at the tips, and the spinner
    q.geo(new THREE.SphereGeometry(0.052, 10, 7).scale(1, 1, 1.5), CREAM);
    for (let b = 0; b < 3; b++) { const a = (b / 3) * TAU, P = (s: number, w: number, d: number) => V(Math.cos(a) * s - Math.sin(a) * w, Math.sin(a) * s + Math.cos(a) * w, d);
      const S: [number, number, number, number][] = [[0.03, 0.022, -0.02, 0.012], [0.2, 0.055, -0.03, 0.02], [0.84, 0.026, -0.012, 0.004], [0.93, 0.02, -0.01, 0.002], [1, 0.006, -0.006, 0]];
      for (let j = 0; j < 4; j++) { const [s0, a0, b0, d0] = S[j], [s1, a1, b1, d1] = S[j + 1], hex = j === 2 ? RED : WHITE; const A = P(s0, a0, d0), B = P(s1, a1, d1), C = P(s1, b1, -d1), E = P(s0, b0, -d0), t = V(0, 0, 0.012 * (1 - s0)), u = V(0, 0, 0.012 * (1 - s1)); q.quad(A.clone().add(t), E.clone().add(t), C.clone().add(u), B.clone().add(u), hex); q.quad(A.clone().sub(t), B.clone().sub(u), C.clone().sub(u), E.clone().sub(t), hex); }
    }
  } });
  const nose = g.p(-0.8 * k + hl + 0.7 * k, hh * 0.5, 0), pose = new THREE.Matrix4(), spin = new THREE.Matrix4(), w = (small ? 3 : 0.55 + 22 / (R + 12)) * (0.9 + at01(x, z) * 0.2), face = -wind + Math.PI / 2;
  c.fleet.add('rotor', x, z, R, (t, m) => { m.copy(pose.makeRotationY(face).setPosition(nose)).multiply(spin.makeRotationZ(-t * w + i * 1.7)); m.scale(SC.setScalar(R)); });
  count(c, 'wind turbines');
}
const SC = new THREE.Vector3();

/** one row of panels: a long ramp, tilted towards the sun */
function row(f: Frame, u0: number, u1: number, v: number, d: number, up: number) {
  const c = f.k, lo = 0.35, hi = lo + d * 0.52, y = (u: number) => { const p = f.p(u, 0, v); return c.world.terrainAt(p.x, p.z) - f.base; };
  const n = Math.max(1, Math.round((u1 - u0) / 14));
  for (let i = 0; i < n; i++) {
    const a = u0 + ((u1 - u0) * i) / n, b = u0 + ((u1 - u0) * (i + 1)) / n - 0.35, g = Math.max(y(a), y(b)), A = f.p(a, g + lo, v - up * d / 2), B = f.p(b, g + lo, v - up * d / 2), C = f.p(b, g + hi, v + up * d / 2), E = f.p(a, g + hi, v + up * d / 2), dn = (p: THREE.Vector3) => p.clone().setY(p.y - 0.12);
    const q = up > 0 ? [B, A, E, C] : [A, B, C, E]; c.P.quad(q[0], q[1], q[2], q[3], i % 2 ? PANEL : PANEL2); c.P.quad(dn(q[3]), dn(q[2]), dn(q[1]), dn(q[0]), INKY); c.P.bar(E, C, 0.05, STEEL, 4); c.P.bar(A, B, 0.05, STEEL, 4);
    for (let k = 1; k < 4; k++) c.D.bar(A.clone().lerp(E, k / 4).add(V(0, 0.02, 0)), B.clone().lerp(C, k / 4).add(V(0, 0.02, 0)), 0.018, 0x8ab4ff, 3);
    for (const u of [a + 0.8, b - 0.8]) f.bar(c.D, [u, g - 0.4, v], [u, g + (lo + hi) / 2, v], 0.06, STEEL, 4);
    f.surf(a, b, v - d / 2, v + d / 2, (_u, w) => g + lo + ((up * (w - v)) / d + 0.5) * (hi - lo), 'solar panel', { deck: true, under: 0.3 });
    f.rail([a, g + hi + 0.05, v + up * d / 2], [b, g + hi + 0.05, v + up * d / 2], 'solar panel', 'coping');
  }
  count(c, 'rows of solar panels');
}
/** the sun's side: south of the line, north of it down under; along whichever way the rows run */
const sunny = (c: Ctx, ang: number) => (Math.cos(ang) * (c.md.proj.lat0 >= 0 ? 1 : -1) > 0 ? -1 : 1);
function table(c: Ctx, f: Feat) {
  const m = minRect(f.pts); if (m.hl < 1.5 || m.hw < 0.5 || c.world.groundAt(f.x, f.z) - c.world.terrainAt(f.x, f.z) > 0.5 || !inside(c, f.x, f.z, 6)) return;
  if (m.hw > 5) { farm(c, f); return; }
  row(new Frame(c, m.cx, m.cz, m.ang, c.world.terrainAt(m.cx, m.cz)), -m.hl, m.hl, 0, Math.min(4.4, m.hw * 2), sunny(c, m.ang));
}
function farm(c: Ctx, f: Feat) {
  // rows running east and west, wherever there's room
  const b = minRect(f.pts), R = Math.hypot(b.hl, b.hw), g = new Frame(c, b.cx, b.cz, 0, c.world.terrainAt(b.cx, b.cz)), up = sunny(c, 0); let made = 0;
  c.ink.push({ t: 'poly', outer: f.pts, holes: f.holes, fill: '#b8cf78' });
  for (let v = -R; v < R && made < 220; v += 7.2) {
    let from = NaN;
    for (let u = -R; u <= R + 7; u += 7) { const p = g.p(u, 0, v), ok = u <= R && pointInRing(p.x, p.z, f.pts) && !f.holes.some((h) => pointInRing(p.x, p.z, h)) && clear(c, p.x, p.z, 2, 8) && clear(c, p.x, p.z + 1.8, 1, 8) && clear(c, p.x, p.z - 1.8, 1, 8); if (ok && isNaN(from)) from = u; if ((!ok || u - from > 60) && !isNaN(from)) { if (u - from > 9) { row(g, from, u - 7 + (ok ? 5 : 0), v, 3.6, up); made++; } from = NaN; } }
  }
}

function substation(c: Ctx, f: Feat, seed: number) {
  const m = minRect(f.pts), rnd = mulberry32(seed ^ Math.round(f.x * 7 + f.z)); if (m.hw < 5 || f.area < 140) return;
  const v = { kind: 'site' as const, outer: f.pts, holes: f.holes, name: f.name } as Parameters<typeof find>[1];
  c.ink.push({ t: 'poly', outer: f.pts, holes: f.holes, fill: '#c9c0d6' });
  for (let i = 0, n = clamp(Math.round(areaOf(v) / 420), 1, 9); i < n; i++) {
    const big = i % 3 !== 2, at = find(c, v, big ? 3.6 : 7, big ? 2.6 : 2.2, rnd, { tries: 40, gap: 1.5, slope: 1.4 }); if (!at) continue; const g = Frame.at(c, at), { P, D } = c;
    if (big) { // a transformer: a ribbed box with horns on
      g.box(P, 0, 0.2, 0, 6, 0.6, 4, CONC); g.box(P, 0, 1.8, 0, 3.8, 2.6, 2.2, 0x7a86c0); g.box(P, 0, 3.2, 0, 4, 0.2, 2.4, 0x98a4dc); for (const s of [-1, 1]) for (let k = 0; k < 6; k++) g.box(D, -1.5 + k * 0.6, 1.7, s * 1.5, 0.16, 2, 0.8, 0x6470aa);
      for (const u of [-1.1, 0, 1.1]) { g.bar(P, [u, 3.2, 0], [u * 1.25, 4.8, 0], 0.09, CREAM, 5); for (let k = 0; k < 4; k++) g.geo(D, new THREE.CylinderGeometry(0.24, 0.24, 0.1, 8), k % 2 ? 0xc85a3a : 0xe0785a, u * (1.02 + k * 0.05), 3.5 + k * 0.32, 0); }
      g.solid(0, 0, 3, 2, 0.5, 'transformer'); g.solid(0, 0, 2, 1.2, 3.3, 'transformer'); for (const s of [-1, 1]) g.rail([-2, 3.36, s * 1.2], [2, 3.36, s * 1.2], 'transformer', 'coping'); g.box(D, 0, 1.6, 2.02, 0.5, 0.5, 0.03, 0xffc628);
    } else { // a gantry, its busbars at grinding height
      for (const u of [-6, 0, 6]) { for (const w of [-1.4, 1.4]) { g.post(u, w, 3.2, 0.1, GALV); g.solid(u, w, 0.14, 0.14, 3.2, 'gantry'); } g.bar(P, [u, 3.2, -1.7], [u, 3.2, 1.7], 0.1, GALV, 5); }
      for (const w of [-1.2, 0, 1.2]) { g.bar(P, [-6.6, 3.5, w], [6.6, 3.5, w], 0.06, 0xffc628, 6); g.rail([-6.6, 3.58, w], [6.6, 3.58, w], 'busbar'); }
    }
    g.keep(at.hu, at.hv, 'substation');
  }
  count(c, 'substations');
}
